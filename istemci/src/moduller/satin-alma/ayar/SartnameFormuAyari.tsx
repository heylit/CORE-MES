import { useDeferredValue, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BOS_SARTNAME_FORMU, SARTNAME_VARSAYILAN_BASLIK, sartnameKagidi, sartnameKisaAdi, type SartnameFormuAyari as Alanlar } from '#paylasilan/satin-alma-belgeleri.ts';
import { SARTNAME_METNI_EN_COK } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { SartnameEkiCevabi, TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { CokSatir, Dugme, Girdi, Kart, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { ikiliOku } from '../../../ortak/veri/dosya-aktarimi.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { Kagit } from '../ekran/Kagit.tsx';
import { SURE, cagri } from '../talep/ortak.ts';
import { SartnameEki } from './SartnameEki.tsx';
import { pdfMetinParcalari, sartnameCikar } from './sartname-cikar.ts';

// Sipariş emri ve teklif isteme formuyla aynı şablon satırı (aynı uç ve sürüm); bu bölüm yalnız sartnameFormu alanını değiştirir.
const ANAHTAR = ['satin-alma', 'teklif-istek-formu'] as const;
const iletisi = (h: unknown) => (h instanceof ApiHatasi && h.durum === 409 ? 'Form bu arada değişti; güncel metin yüklendi, değişikliğinizi yeniden yapın.'
  : h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Şartname kaydedilemedi; yeniden deneyin.');
const temizle = (t: Alanlar): Alanlar => ({
  baslik: t.baslik.trim(), dokNo: t.dokNo.trim(), revTarihi: t.revTarihi.trim(), revNo: t.revNo.trim(), bolum: t.bolum.trim(), kisaAd: (t.kisaAd ?? '').trim(),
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
  const [alinan, alinanYaz] = useState<string | null>(null);
  const ek = useQuery({ queryKey: ['satin-alma', 'siparis-emri-sartnamesi'], queryFn: (): Promise<SartnameEkiCevabi> => cagri.get('/satin-alma-siparis-emri-sartnamesi', SURE) });
  // PDF'ten al: metin tarayıcıda çıkarılır, kaydedilmemiş taslağa yazılır; kullanıcı gözden geçirip kaydeder.
  const pdftenAl = useMutation({
    mutationFn: async (kaynak: File | string) => {
      const veri = typeof kaynak === 'string' ? await ikiliOku(`/satin-alma-siparis-emri-sartnamesi/${kaynak}/dosya`) : new Uint8Array(await kaynak.arrayBuffer());
      return sartnameCikar(await pdfMetinParcalari(veri));
    },
    onSuccess: (c) => {
      if (c.metin.trim() === '') { alinanYaz(null); hataYaz('PDF\'te okunabilir metin bulunamadı (taranmış belge olabilir); metni elle yazın.'); return; }
      const temel = taslak ?? kayitli;
      taslakYaz({ ...temel, baslik: c.baslik || temel.baslik, dokNo: c.dokNo || temel.dokNo, revTarihi: c.revTarihi || temel.revTarihi, revNo: c.revNo || temel.revNo,
        bolum: c.bolum || temel.bolum, kisaAd: c.kisaAd || (temel.kisaAd ?? ''), metin: c.metin.slice(0, SARTNAME_METNI_EN_COK) });
      hataYaz(null);
      const firma = c.firma ? ` "${c.firma}" {FIRMA}, "${c.kisaAd}" {FIRMA_KISA} yapıldı.` : ' Firma adı bulunamadı; metinde geçiyorsa {FIRMA} ile değiştirin.';
      alinanYaz(`PDF'ten ${String(c.metin.split('\n').length)} paragraf alındı. Her sayfadaki bant, alt bilgi ve sondaki imza alanı atıldı`
        + `${c.atilanSayfa > 0 ? `, şartname olmayan ${String(c.atilanSayfa)} sayfa alınmadı` : ''}.${firma} Gözden geçirip kaydedin.`);
    },
    onError: () => { alinanYaz(null); hataYaz('PDF okunamadı; dosyanın bozuk ya da şifreli olmadığını denetleyin.'); },
  });
  const kaydet = useMutation({
    mutationFn: ({ surum, icerik }: { surum: number; icerik: TeklifIstekFormuIcerigi }) => cagri.post('/satin-alma-teklif-istek-formu/kaydet', { govde: { surum, icerik }, ...SURE }),
    onSuccess: (c: TeklifIstekFormuCevabi) => {
      istemci.setQueryData(ANAHTAR, c); taslakYaz(null); hataYaz(null); alinanYaz(null); bildir('tamam', 'Şartname kaydedildi.');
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
  const dosya = ek.data?.dosya ?? null;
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
            <div className="sa-sft-al">
              <span className="sa-ifa-not">Kendi şartname PDF'inizden metni alın; bant, logo, alt bilgi ve imza alanı atılır, firma adları yer tutucuya çevrilir.</span>
              <Dugme simge="download" disabled={!dosya || pdftenAl.isPending} yukleniyor={pdftenAl.isPending && typeof pdftenAl.variables === 'string'}
                title={dosya ? undefined : 'Yüklü şartname PDF\'i yok; aşağıdan yükleyin ya da dosya seçin.'}
                onClick={() => { if (dosya) pdftenAl.mutate(dosya.ozet); }}>Yüklü PDF'ten al</Dugme>
              <Girdi etiket="Başka PDF'ten al" type="file" accept="application/pdf,.pdf" disabled={pdftenAl.isPending}
                onChange={(e) => { const d = e.target.files?.[0]; e.target.value = ''; if (d) pdftenAl.mutate(d); }} />
            </div>
            {alinan && <p className="sa-ifa-not sa-sft-alindi" role="status">{alinan}</p>}
            <CokSatir etiket="Şartname metni" rows={14} value={t.metin} maxLength={SARTNAME_METNI_EN_COK} onChange={yaz('metin')}
              ipucu={'Her satır bir paragraf. "1- SİPARİŞ" gibi numarayla başlayan satır madde başlığıdır (kalın); "**" ile başlayan satır kalın paragraftır. '
                + '{FIRMA} yerine firma unvanı ("Teklif formu" sekmesi, Firma bilgileri), {FIRMA_KISA} yerine kısa ad basılır.'} />
            <Girdi etiket="Kısa ad" value={t.kisaAd ?? ''} maxLength={40} onChange={yaz('kisaAd')}
              ipucu={`{FIRMA_KISA} yerine basılır. Boşsa firma unvanının ilk sözcüğü${kurum ? ` ("${sartnameKisaAdi({}, kurum)}")` : ''}.`} />
            {hata && <p className="sa-ifa-hata" role="alert">{hata}</p>}
            <div className="sa-ifa-dugmeler">
              <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydet.isPending}
                onClick={() => kaydet.mutate({ surum: c.surum, icerik: { ...c.icerik, sartnameFormu: yazilan } })}>Şartnameyi kaydet</Dugme>
              <Dugme disabled={taslak === null || kaydet.isPending} onClick={() => { taslakYaz(null); hataYaz(null); alinanYaz(null); }}>Vazgeç</Dugme>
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
