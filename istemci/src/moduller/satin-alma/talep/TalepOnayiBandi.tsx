import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { Bant, Dugme, Girdi, Pencere, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { Link } from 'react-router-dom';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { eylemAdresi } from './eylem-adresi.ts';
import { DURUM, SURE, anahtarlar, cagri } from './ortak.ts';

// 4416 a: rozet sunucunun hesapladığı statüdür; reddedilen talep sahibindedir (ret notu yalnız sahibine gelir). Statü gelmezse saklanan durumun adı.
export const statuMetni = (t: Pick<Talebim, 'durum' | 'statu' | 'talepOnayiReddi'>): string =>
  (t.durum === 'talep_onayda' && t.talepOnayiReddi ? 'Reddedildi, sahibinde' : t.statu ? TALEP_STATU_ADLARI[t.statu] : DURUM[t.durum].metin);

// 4416 a: onay bekleyen talep salt okunur; reddedilen talebi sahibi düzeltir (Düzenle) ve yeniden onaya gönderir.
export function TalepOnayiBandi({ t }: { t: Talebim }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const gonder = useMutation({
    mutationFn: () => cagri.post('/satin-alma-talepleri/:id/onaya-gonder', { parametre: { id: t.id }, govde: { surum: t.surum ?? 0 }, ...SURE }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }); bildir('tamam', `${t.no} yeniden onaya gönderildi.`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Talep onaya gönderilemedi.')); },
  });
  if (t.talepOnayiReddi === null || t.talepOnayiReddi === undefined) {
    return <Bant ton="bilgi" baslik="Talep onayı bekliyor">Talep onaylanınca satın almaya düşer; o zamana kadar teklif istenmez ve talep değişmez.</Bant>;
  }
  return (
    <Bant ton="uyari" baslik="Talep onayında reddedildi"
      eylem={t.surum === undefined ? undefined : <Dugme tur="birincil" simge="next" yukleniyor={gonder.isPending} onClick={() => gonder.mutate()}>Yeniden gönder</Dugme>}>
      Ret notu: {t.talepOnayiReddi}. Düzenleyip yeniden onaya gönderin.
    </Bant>
  );
}

// 4542 a: onaycı talebi Talepler tablosundan ya da talep sayfasından küçük pencerede onaylar: kalemler, not, Onayla ve Reddet (ret notu
// zorunlu). Karar Onaylar sayfasındakiyle aynı uçtur; dört göz, vekalet ve sürüm sunucudadır.
type Kalem = Talebim['kalemler'][number];
const KALEM_SUTUNLARI: Sutun<Kalem>[] = [
  { anahtar: 'ad', baslik: 'Kalem', hucre: (k) => k.ad },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (k) => `${k.miktar ?? '–'} ${k.birim}` },
];

// 4557: Talepler tablosundaki Onayla ve Reddet aynı pencereyi açar; Reddet not alanından başlar. Fiyat onayında pencere kararın
// tedarikçisini ve tutarını gösterir (fiyat gören uç); tablo cevabı fiyat taşımaz.
export type OnayTuru = 'talep' | 'fiyat';
const TL = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2 });
const tl = (x: string | null | undefined) => (x === null || x === undefined ? '–' : TL.format(Number(x)));
export function useTalepOnayiPenceresi(): { ac: (t: Talebim, tur?: OnayTuru, odak?: 'onay' | 'ret') => void; pencere: ReactNode } {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const [t, tYaz] = useState<Talebim | null>(null);
  const [tur, turYaz] = useState<OnayTuru>('talep');
  const [odak, odakYaz] = useState<'onay' | 'ret'>('onay');
  const fiyat = tur === 'fiyat' && t !== null;
  // Reddet ile açılan pencerede yazılacak ilk şey ret notudur; pencere kendi odağını verdikten sonra not alanına geçilir.
  useEffect(() => {
    if (t === null || odak !== 'ret') return undefined;
    const z = setTimeout(() => { document.querySelector<HTMLInputElement>('[data-onay-notu]')?.focus(); }, 0);
    return () => { clearTimeout(z); };
  }, [t, odak]);
  const ozet = useQuery({
    queryKey: ['satin-alma', 'degerlendirme', t?.id ?? ''],
    queryFn: () => cagri.get('/satin-alma-talepleri/:id/degerlendirme', { parametre: { id: t!.id }, ...SURE }),
    enabled: fiyat,
  });
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const karar = useMutation({
    mutationFn: ({ talep, sonuc, fiyat: f }: { talep: Talebim; sonuc: 'onay' | 'ret'; fiyat: boolean }) => {
      const istek = { parametre: { id: talep.id }, govde: { sonuc, notlar: not.trim(), surum: talep.surum ?? 0 }, ...SURE };
      return f ? cagri.post('/satin-alma-talepleri/:id/karar-onayi', istek) : cagri.post('/satin-alma-talepleri/:id/talep-onayi', istek);
    },
    onSuccess: (_c, { talep, sonuc, fiyat: f }) => {
      void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      bildir('tamam', f
        ? (sonuc === 'onay' ? `${talep.no} fiyatı onaylandı; sipariş verilebilir.` : `${talep.no} fiyatı reddedildi; değerlendirmeye döndü.`)
        : (sonuc === 'onay' ? `${talep.no} onaylandı; satın almaya düştü.` : `${talep.no} reddedildi; talep sahibine döndü.`));
      tYaz(null);
    },
    onError: (h) => { hataYaz(hataIletisi(h, 'Karar kaydedilemedi.')); },
  });
  const ver = (sonuc: 'onay' | 'ret') => {
    if (!t) return;
    if (sonuc === 'ret' && !not.trim()) { hataYaz('Ret nedenini Not alanına yazın; talep sahibi görür.'); return; }
    hataYaz(null);
    karar.mutate({ talep: t, sonuc, fiyat: tur === 'fiyat' });
  };
  const kalemler = t?.kalemler ?? [];
  const pencere = (
    <Pencere acik={t !== null} kapat={() => tYaz(null)} baslik={t ? `${tur === 'fiyat' ? 'Fiyatı onayla' : 'Talebi onayla'}: ${t.no.replaceAll('-', '\u2011')}` : 'Talebi onayla'}
      alt={<>
        <Dugme onClick={() => tYaz(null)}>Vazgeç</Dugme>
        <Dugme simge="x" disabled={karar.isPending} onClick={() => ver('ret')}>Reddet</Dugme>
        <Dugme tur="birincil" simge="check" yukleniyor={karar.isPending && karar.variables?.sonuc === 'onay'} onClick={() => ver('onay')}>Onayla</Dugme>
      </>}>
      <div className="sa-talep">
        <p className="sa-talep-not">{tur === 'fiyat'
          ? 'Onaylanınca seçilen teklif siparişe hazır olur. Reddedilirse karar değerlendirmeye döner; not satın almacıya gider.'
          : 'Onaylanınca talep satın almaya düşer ve teklif istenir. Reddedilirse not talep sahibine gider.'}</p>
        {t && <p><b>{t.baslik}</b>{t.talepEdenAdi ? ` · ${t.talepEdenAdi}` : ''}</p>}
        {fiyat && <FiyatOzeti yukleniyor={ozet.isPending} veri={ozet.data ?? null} talep={t} />}
        <Tablo etiket="Talep kalemleri" kip="kayit" sutunlar={KALEM_SUTUNLARI} satirlar={kalemler} satirAnahtari={(k) => k.id ?? k.ad} bosMesaj="Kalem yok." />
        <Girdi etiket="Not (ret için zorunlu)" value={not} maxLength={1000} data-onay-notu="" onChange={(e) => notYaz(e.target.value)} />
        {hata && <p className="sa-talep-hata" role="alert">{hata}</p>}
      </div>
    </Pencere>
  );
  return { ac: (x, y = 'talep', o = 'onay') => { tYaz(x); turYaz(y); odakYaz(o); notYaz(''); hataYaz(null); }, pencere };
}

type Degerlendirme = Awaited<ReturnType<typeof cagri.get<'/satin-alma-talepleri/:id/degerlendirme'>>>;
function FiyatOzeti({ yukleniyor, veri, talep }: { yukleniyor: boolean; veri: Degerlendirme | null; talep: Talebim }) {
  if (yukleniyor) return <p className="sa-talep-not">Teklifler okunuyor…</p>;
  if (!veri?.karar) return <p className="sa-talep-not">Kararın tutarı okunamadı. <Link className="sa-tl-bag" to={eylemAdresi(talep, 'onay')}>Karşılaştırmayı aç</Link></p>;
  const icerde = veri.teklifler.filter((q) => q.disarida === null && q.tlToplam !== null).map((q) => Number(q.tlToplam));
  const enDusuk = icerde.length ? String(Math.min(...icerde)) : null;
  const fark = enDusuk === null ? null : Number(veri.karar.tlToplam) - Number(enDusuk);
  return (
    <dl className="sa-fiyat-ozeti">
      <div><dt>Seçilen tedarikçi</dt><dd>{veri.karar.firmalar?.join(', ') || '–'}</dd></div>
      <div><dt>Karar tutarı</dt><dd className="num"><b>{tl(veri.karar.tlToplam)}</b></dd></div>
      <div><dt>En düşük teklif</dt><dd className="num">{tl(enDusuk)}{fark !== null && fark > 0 ? ` (fark ${tl(String(fark))})` : ''}</dd></div>
      <div><dt>Teklif</dt><dd>{`${String(veri.teklifler.length)} firma`}</dd></div>
      {veri.karar.basamak && <div><dt>Onay basamağı</dt><dd>{veri.karar.basamak}</dd></div>}
      <div><dt>Karşılaştırma</dt><dd><Link className="sa-tl-bag" to={eylemAdresi(talep, 'onay')}>Karşılaştırmayı aç</Link></dd></div>
    </dl>
  );
}
