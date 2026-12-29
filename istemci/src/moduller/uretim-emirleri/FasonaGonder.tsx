import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FasonGidisGovdesi, FasonHareketiCevabi, SiradakiFasonCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tasinamayanUyarisi } from './fason-uyari.ts';
import { Dugme, DurumKutusu, Girdi, GitBaglantisi } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import './uretim-emirleri.css';

// Malzeme · Teslim panelindeki "Fasona gönder" bölümü (kart #97, soru 92 b): okutulan emrin sıradaki fason iş emrine gidiş yazar.
// Gidiş Dış operasyonlardakiyle aynı komuttur (`uretim-emirleri.fason`); adet sınırını sunucu denetler, ekran iletisini gösterir.
// Teslimi sevkiyat işi yapar; parça bu komutla firmanın Yolda konumuna geçer.
const sayi = (m: string): number | null => (/^\d+$/.test(m.trim()) ? Number(m.trim()) : null);

// 5057: dalları birleştiren fasonda bir dalın parçası eksikse ret, bütün dallarda hazır olan adedi de söyler; kutuya o yazılır.
const hazirAdet = (x: unknown): number | null => {
  const n = x instanceof ApiHatasi ? (x.govde.ayrinti as { hazirAdet?: unknown } | null | undefined)?.hazirAdet : undefined;
  return typeof n === 'number' && n > 0 ? n : null;
};

// Kutu kendiliğinden değişince reddedilen basışın ikinci dokunuşu yeni adedi görülmeden göndermesin.
export const ADET_KILIDI_MS = 800;

function Gonderim({ f }: { f: NonNullable<SiradakiFasonCevabi['fason']> }) {
  const istemci = useQueryClient();
  const kalan = Math.max(f.gonderilebilir - f.gonderilen, 0);
  const [adet, setAdet] = useState(String(kalan));
  const [hata, setHata] = useState<string | null>(null);
  const [tamam, setTamam] = useState<string | null>(null);
  // Aynı gidişin yeniden gönderimi aynı kimlikle gider: ağ kopunca adet iki kez sayılmaz.
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [kilitli, setKilitli] = useState(false);
  useEffect(() => {
    if (!kilitli) return undefined;
    const sure = setTimeout(() => { setKilitli(false); }, ADET_KILIDI_MS);
    return () => { clearTimeout(sure); };
  }, [kilitli]);
  const gonder = useMutation({
    mutationFn: (govde: FasonGidisGovdesi) => tekrarKorumaliGonder((deneme) => api.post<FasonHareketiCevabi>(
      `/adimli-emirler/${f.uretimEmriId}/is-emirleri/${f.isEmriId}/fason-gidis`, govde, deneme), { istekKimligi: kimlik }),
    onSuccess: (c, g) => {
      // 4000: gönderim yazıldı ama istasyonda parça yoksa stok taşınmadı; depocu uyarılır.
      if ((c.tasinamayan ?? 0) > 0) setHata(tasinamayanUyarisi(f.emirNo, c.tasinamayan!));
      else setTamam(`${f.emirNo}: ${g.adet} adet fasona gönderildi.`);
      if (c.uyari !== undefined) setHata(c.uyari);
      setKimlik(yeniIstekKimligi());
      void istemci.invalidateQueries({ queryKey: anahtarlar.siradakiFason(f.uretimEmriId) });
    },
    onError: (x) => {
      setHata(hataIletisi(x, 'Kaydedilemedi; yeniden deneyin.'));
      const hazir = hazirAdet(x);
      if (hazir === null) return;
      setAdet(String(hazir));
      setKilitli(true);
      setKimlik(yeniIstekKimligi());
    },
  });
  const kaydet = () => {
    setHata(null); setTamam(null);
    const a = sayi(adet);
    if (a === null || a === 0) { setHata('Gönderilen adedi sıfırdan büyük tam sayı olarak yazın.'); return; }
    gonder.mutate({ adet: a });
  };
  return (
    <form className="tc-emir-form" onSubmit={(e) => { e.preventDefault(); kaydet(); }} noValidate>
      <p className="tc-emir-not">
        {f.emirNo}, adım {f.opNo} {f.ad}{f.firma ? `, ${f.firma}` : ''}. Giden {f.gonderilen} / {f.gonderilebilir}, dönen {f.donenSaglam}, hurda {f.donenHurda}.
      </p>
      {f.firmaBekleniyor === true ? <p className="tc-emir-not" role="status">Firma bekleniyor: satın alma firmayı seçmeden fasona gönderilmez.</p>
        : kalan === 0 ? <p className="tc-emir-not">Gönderilebilecek adedin hepsi gönderildi.</p> : (
        <div className="tc-emir-ust">
          <Girdi etiket="Gönderilen adet" inputMode="numeric" value={adet} onChange={(e) => setAdet(e.target.value)} required />
          <Dugme tur="birincil" simge="truck" type="submit" yukleniyor={gonder.isPending} disabled={kilitli}>Fasona gönder</Dugme>
        </div>
      )}
      {hata && <p className="tc-emir-hata" role="alert">{hata}</p>}
      {tamam && <p className="tc-emir-not" role="status">{tamam}</p>}
    </form>
  );
}

export const TEDARIKCILER = '/musteri-tedarikci?tur=tedarikci';

// Fason yetkisi olmayan kişide bölüm hiç görünmez ve sunucu sorulmaz.
export function FasonaGonder({ uretimEmriId }: { uretimEmriId: number }) {
  const yetkili = (useOturum().data?.islemler ?? []).includes('uretim-emirleri.fason');
  const q = useQuery({
    queryKey: anahtarlar.siradakiFason(uretimEmriId), enabled: yetkili,
    queryFn: () => api.get<SiradakiFasonCevabi>(`/adimli-emirler/${uretimEmriId}/siradaki-fason`),
  });
  if (!yetkili) return null;
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Fason adımı okunamadı.')} yenile={() => { void q.refetch(); }} />;
  if (q.data.fason === null) return <DurumKutusu durum="bos" mesaj="Bu emrin sıradaki adımı fason değil." />;
  // 4657: gidiş açılmıyorsa sunucunun yazdığı gerçek neden (öncül başlamadı, sayılmış sağlam yok, firma bekleniyor).
  // 4657 madde 8 (4668 D3): firma bekleyen adımda firma Müşteri ve Tedarikçi'de açılır, sonra emrin adımından seçilir.
  if (q.data.fason.engel != null) {
    return (
      <DurumKutusu durum="bos" mesaj={q.data.fason.engel}>
        {q.data.fason.firmaBekleniyor === true && <GitBaglantisi to={TEDARIKCILER}>Firmayı Müşteri ve Tedarikçi'de açın</GitBaglantisi>}
      </DurumKutusu>
    );
  }
  return <Gonderim key={q.data.fason.isEmriId} f={q.data.fason} />;
}
