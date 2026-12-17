import { useDeferredValue, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BOS_SARTNAME_FORMU, SARTNAME_VARSAYILAN_BASLIK, sartnameKagidi, type SartnameFormuAyari as Alanlar } from '#paylasilan/satin-alma-belgeleri.ts';
import { SARTNAME_METNI_EN_COK } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { CokSatir, Dugme, Girdi, Kart, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { Kagit } from '../ekran/Kagit.tsx';
import { SURE, cagri } from '../talep/ortak.ts';
import { SartnameEki } from './SartnameEki.tsx';

// Sipariş emri ve teklif isteme formuyla aynı şablon satırı (aynı uç ve sürüm); bu bölüm yalnız sartnameFormu alanını değiştirir.
const ANAHTAR = ['satin-alma', 'teklif-istek-formu'] as const;
const iletisi = (h: unknown) => (h instanceof ApiHatasi && h.durum === 409 ? 'Form bu arada değişti; güncel metin yüklendi, değişikliğinizi yeniden yapın.'
  : h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Şartname kaydedilemedi; yeniden deneyin.');
const temizle = (t: Alanlar): Alanlar => ({
  baslik: t.baslik.trim(), dokNo: t.dokNo.trim(), revTarihi: t.revTarihi.trim(), revNo: t.revNo.trim(), bolum: t.bolum.trim(),
  metin: t.metin.replace(/\r\n?/g, '\n').split('\n').map((x) => x.trimEnd()).join('\n').trim(),
});

// 4581: Genel Satınalma Şartnamesi, Sipariş Emri ile aynı form düzeninde (bant, logo, Dok. No, revizyon, Sayfa n / N, alt bilgi).
// Metin doluysa Sipariş Emri'nin arkasına bu formla basılır; boşsa yüklü şartname PDF'i (varsa) eklenir.
export function SartnameFormuAyari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useQuery({ queryKey: ANAHTAR, queryFn: () => cagri.get('/satin-alma-teklif-istek-formu', SURE) });
  const logo = useKurumLogosu();
  const [taslak, taslakYaz] = useState<Alanlar | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const kaydet = useMutation({
    mutationFn: ({ surum, icerik }: { surum: number; icerik: TeklifIstekFormuIcerigi }) => cagri.post('/satin-alma-teklif-istek-formu/kaydet', { govde: { surum, icerik }, ...SURE }),
    onSuccess: (c: TeklifIstekFormuCevabi) => {
      istemci.setQueryData(ANAHTAR, c); taslakYaz(null); hataYaz(null); bildir('tamam', 'Şartname kaydedildi.');
      void istemci.invalidateQueries({ queryKey: ['satin-alma', 'siparis-emri-sartnamesi'] });
    },
    onError: (h) => {
      hataYaz(iletisi(h));
      if (h instanceof ApiHatasi && h.durum === 409) { taslakYaz(null); void istemci.invalidateQueries({ queryKey: ANAHTAR }); }
    },
  });
  const kayitli = { ...BOS_SARTNAME_FORMU, ...(form.data?.icerik.sartnameFormu ?? {}) };
  const t = taslak ?? kayitli;
  const yazilan = temizle(t);
  // Yazarken kâğıt her harfte yeniden yerleşmesin: ön izleme ertelenmiş değerle çizilir.
  const onizlenen = useDeferredValue(yazilan);
  const anahtar = JSON.stringify(onizlenen);
  const se = form.data?.icerik.siparisEmri;
  const gizlilik = se?.gizlilik ?? '', uyari = se?.uyari ?? '', kurum = form.data?.kurum.unvan ?? '';
  const kagit = useMemo(() => {
    const k = sartnameKagidi(JSON.parse(anahtar) as Alanlar, { gizlilik, uyari }, null, kurum);
    if (k === null) return null;
    const { logo: _l, ...x } = k;
    return x;
  }, [anahtar, gizlilik, uyari, kurum]);
  if (!form.isSuccess) return null;
  const c = form.data;
  const degisti = taslak !== null && JSON.stringify(yazilan) !== JSON.stringify(temizle(kayitli));
  const yaz = (ad: keyof Alanlar) => (e: { target: { value: string } }) => { taslakYaz({ ...t, [ad]: e.target.value }); };
  return (
    <div className="sa-ifa sa-sft">
      <div className="sa-ifa-sol">
        <Kart baslik="Şartname" simge="file">
          <div className="sa-ifa-alanlar">
            <p className="sa-ifa-not">Genel Satınalma Şartnamesi, Sipariş Emri ile aynı form düzeninde basılır ve Sipariş Emri PDF'inin arkasına eklenir
              (Yazdır / PDF ve e-posta eki). Kendi doküman no'su, revizyonu ve sayfa numarası vardır; gizlilik derecesi, logo ve alt bilgi uyarısı
              Sipariş emri ile ortaktır. Sonunda alıcı ve tedarikçi için imza alanı vardır. Metin boşsa şartname formu basılmaz.</p>
            <Girdi etiket="Başlık" ipucu={`Boşsa "${SARTNAME_VARSAYILAN_BASLIK}".`} value={t.baslik} maxLength={80} onChange={yaz('baslik')} />
            <div className="sa-ifa-cift">
              <Girdi etiket="Doküman no" value={t.dokNo} maxLength={40} onChange={yaz('dokNo')} />
              <Girdi etiket="Bölüm" value={t.bolum} maxLength={60} onChange={yaz('bolum')} />
            </div>
            <div className="sa-ifa-cift">
              <Girdi etiket="Revizyon tarihi" value={t.revTarihi} maxLength={20} onChange={yaz('revTarihi')} />
              <Girdi etiket="Revizyon no" value={t.revNo} maxLength={10} onChange={yaz('revNo')} />
            </div>
            <CokSatir etiket="Şartname metni" rows={14} value={t.metin} maxLength={SARTNAME_METNI_EN_COK} onChange={yaz('metin')}
              ipucu={'Her satır bir paragraf. "1- SİPARİŞ" gibi numarayla başlayan satır madde başlığıdır (kalın); "**" ile başlayan satır kalın paragraftır.'} />
            {hata && <p className="sa-ifa-hata" role="alert">{hata}</p>}
            <div className="sa-ifa-dugmeler">
              <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydet.isPending}
                onClick={() => kaydet.mutate({ surum: c.surum, icerik: { ...c.icerik, sartnameFormu: yazilan } })}>Şartnameyi kaydet</Dugme>
              <Dugme disabled={taslak === null || kaydet.isPending} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
            </div>
          </div>
        </Kart>
        <SartnameEki metinli={kayitli.metin.trim() !== ''} />
      </div>
      <div className="sa-ifa-sag">
        {kagit === null
          ? <p className="sa-ifa-not" role="note">Şartname metni boş; ön izleme metin yazılınca görünür.</p>
          : <Kagit kagit={kagit} logo={logo.data?.logo ?? null} etiket="Şartnamenin ön izlemesi"
            yedek={<p className="sa-ifa-not" role="note">Ön izleme çizilemedi; kaydedilen şartname yine PDF'e basılır.</p>} />}
      </div>
    </div>
  );
}
